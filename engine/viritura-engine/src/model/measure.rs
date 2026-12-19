use super::barline::Barline;
use super::beam::Beam;
use super::chord_symbol::ChordSymbol;
use super::clef::{Clef, PositionedClef, RhythmicPosition};
use super::direction::{
    Coda, DynamicGroup, Fine, Jump, MarkerTexts, MultiStaffPlacement, Ottava, Pedal, RehearsalMark,
    Segno, Tempo, TextExpression,
};
use super::event::{ArpeggioDirection, Glissando, Sequence};
use super::key::KeySignature;
use super::kit::KitComponent;
use super::repeat::{Ending, RepeatEnd, RepeatStart};
use super::staff_meter::StaffMeterChange;
use super::time::{GroupingDisplay, TimeSignature};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

mod global_fermatas;
mod tempo_wire;
pub use global_fermatas::{GlobalFermata, GlobalFermataClickBehavior};

/// Generic wrapper for the MNX `_x` vendor extension dict.
/// `T` is the vendor-specific payload (e.g. `GlobalMeasureExtensions`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct VendorExtensions<T> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub viritura: Option<T>,
}

/// Viritura vendor extensions on a global measure (`_x.viritura`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct GlobalMeasureExtensions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fermatas: Option<Vec<GlobalFermata>>,
    /// Rehearsal mark (e.g. "A", "B")
    #[serde(skip_serializing_if = "Option::is_none", rename = "rehearsalMark")]
    pub rehearsal_mark: Option<RehearsalMark>,
    /// Authored text owned by this measure's segno, coda, fine, or jump.
    #[serde(skip_serializing_if = "Option::is_none", rename = "markerText")]
    pub marker_text: Option<MarkerTexts>,
    /// Open-meter semantic kept outside standard MNX `time.display`.
    #[serde(skip_serializing_if = "Option::is_none", rename = "senzaMisura")]
    pub senza_misura: Option<bool>,
    /// Score-wide harmony events at rhythmic positions in this measure.
    #[serde(skip_serializing_if = "Option::is_none", rename = "chordSymbols")]
    pub chord_symbols: Option<Vec<ChordSymbol>>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "systemText")]
    pub system_text: Option<Vec<super::system_text::SystemText>>,
    /// Playback metadata retained unchanged to identify its printed label.
    #[serde(skip_serializing_if = "Option::is_none", rename = "gradualTempo")]
    pub gradual_tempo: Option<serde_json::Value>,
}

/// A global measure — score-wide properties (MNX global.measures[n]).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(into = "tempo_wire::GlobalMeasureWire")]
pub struct GlobalMeasure {
    /// Native MNX global marking, including its global attributes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub caesura: Option<GlobalCaesura>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// Custom measure number override (MNX `number`).
    /// When set, overrides the default sequential numbering.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time: Option<TimeSignature>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<KeySignature>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub barline: Option<Barline>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "repeatStart")]
    pub repeat_start: Option<RepeatStart>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "repeatEnd")]
    pub repeat_end: Option<RepeatEnd>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ending: Option<Ending>,
    /// Tempo markings in this measure (MNX `tempos[]`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tempos: Option<Vec<Tempo>>,
    /// Segno marker (MNX `segno`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub segno: Option<Segno>,
    /// Fine marker (MNX `fine`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fine: Option<Fine>,
    /// Jump direction (MNX `jump`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub jump: Option<Jump>,
    /// Coda marker (MNX `coda`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coda: Option<Coda>,
    /// Vendor extensions (`_x.viritura`)
    #[serde(skip_serializing_if = "Option::is_none", rename = "_x")]
    pub extensions: Option<VendorExtensions<GlobalMeasureExtensions>>,
}

/// One global owner with the same native geometry as an event caesura.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GlobalCaesura {
    #[serde(flatten)]
    pub marking: super::direction::Caesura,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "_c")]
    pub class: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "_x")]
    pub extensions: Option<serde_json::Value>,
}

// -- GlobalMeasure: model-internal type (no Deserialize).
//
// Construction goes through `promote::measure::promote_global_measure`
// (full parse) or `promote::promote_global_measure_json` (external
// patch flow). See `docs/spec/data-model-pipeline.md`.

impl GlobalMeasure {
    pub fn fermatas(&self) -> &[GlobalFermata] {
        self.extensions
            .as_ref()
            .and_then(|extensions| extensions.viritura.as_ref())
            .and_then(|vendor| vendor.fermatas.as_deref())
            .unwrap_or_default()
    }

    pub fn tempo_ramp_text_id(&self) -> Option<&str> {
        self.extensions
            .as_ref()?
            .viritura
            .as_ref()?
            .gradual_tempo
            .as_ref()?
            .get("systemTextId")?
            .as_str()
    }

    pub fn system_text(&self) -> Option<&[super::system_text::SystemText]> {
        self.extensions
            .as_ref()?
            .viritura
            .as_ref()?
            .system_text
            .as_deref()
    }
    /// Convenience accessor for `_x.viritura.rehearsalMark`.
    pub fn rehearsal_mark(&self) -> Option<&RehearsalMark> {
        self.extensions
            .as_ref()?
            .viritura
            .as_ref()?
            .rehearsal_mark
            .as_ref()
    }
    /// Convenience accessor for the native MNX `coda` marker.
    pub fn coda(&self) -> Option<&Coda> {
        self.coda.as_ref()
    }
    /// Authored text owned by this measure's navigation markers.
    pub fn marker_text(&self) -> Option<&MarkerTexts> {
        self.extensions
            .as_ref()?
            .viritura
            .as_ref()?
            .marker_text
            .as_ref()
    }
    /// Score-wide harmony events in this measure.
    pub fn chord_symbols(&self) -> Option<&[ChordSymbol]> {
        self.extensions
            .as_ref()?
            .viritura
            .as_ref()?
            .chord_symbols
            .as_deref()
    }
}

/// A part-specific measure (MNX parts[n].measures[m]).
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct PartMeasure {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clefs: Option<Vec<PositionedClef>>,
    #[serde(default)]
    pub sequences: Vec<Sequence>,
    /// Arpeggio markings in this measure (MNX `arpeggios[]`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arpeggios: Option<Vec<MnxArpeggio>>,
    /// Non-arpeggio markings in this measure (MNX `nonArpeggios[]`)
    #[serde(skip_serializing_if = "Option::is_none", rename = "nonArpeggios")]
    pub non_arpeggios: Option<Vec<NonArpeggio>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beams: Option<Vec<Beam>>,
    /// Dynamic markings in this measure (MNX `dynamics[]`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dynamics: Option<Vec<DynamicGroup>>,
    /// Ottava markings in this measure (MNX `ottavas[]`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ottavas: Option<Vec<Ottava>>,
    /// Simile marking covering this measure and the following `number - 1`
    /// measures (MNX `measureRepeat`).
    #[serde(skip_serializing_if = "Option::is_none", rename = "measureRepeat")]
    pub measure_repeat: Option<MeasureRepeat>,
    /// Staff-line configuration changes in this measure (MNX `staffConfigs`).
    #[serde(skip_serializing_if = "Option::is_none", rename = "staffConfigs")]
    pub staff_configs: Option<Vec<PositionedStaffConfig>>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "stringConfigs")]
    pub string_configs: Option<Vec<super::tablature::PositionedStringConfig>>,
    #[serde(skip)]
    pub(crate) projected_string_configs: Vec<super::tablature::ProjectedStringConfig>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "harpPedals")]
    pub harp_pedals: Option<Vec<super::harp::HarpPedalSetting>>,
    /// Piano pedal markings in this measure (Viritura extension `_x.viritura.pedals[]`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pedals: Option<Vec<Pedal>>,
    /// Positioned text in this measure (native MNX `text[]`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expressions: Option<Vec<TextExpression>>,
    /// User-specified condensing override for this measure (Viritura extension `_x.viritura.condensingOverride`).
    /// Values: "unison", "solo1", "solo2", "amalgamate", "divisi", "stemmedSolo"
    #[serde(skip_serializing_if = "Option::is_none", rename = "condensingOverride")]
    pub condensing_override: Option<String>,
    /// Per-staff grouping-display occurrence overrides for this measure
    /// (Viritura extension `_x.viritura.groupingDisplayOverrides[]`). Targets
    /// a specific staff of this part measure and forces that staff's meter to
    /// the named mode, taking precedence over the time signature's own
    /// occurrence override and the document house style.
    #[serde(
        skip_serializing_if = "Option::is_none",
        rename = "groupingDisplayOverrides"
    )]
    pub grouping_display_overrides: Option<Vec<StaffGroupingDisplayOverride>>,
    /// Per-staff synchronous local meter changes/resets for this measure
    /// onward (Viritura extension `_x.viritura.staffMeters[]`). Each entry
    /// sets a staff-local meter distinct from the global meter (still
    /// synchronized to the shared barline grid via `sharedDuration` or
    /// `fitMeasure`), or resets the staff back to following the global
    /// meter. Declarations inherit until changed or reset; see
    /// [`crate::model::staff_meter`].
    #[serde(skip_serializing_if = "Option::is_none", rename = "staffMeters")]
    pub staff_meters: Option<Vec<StaffMeterChange>>,
    /// Provisional instrument/transposition changes from `_x.viritura`.
    #[serde(skip_serializing_if = "Option::is_none", rename = "instrumentChanges")]
    pub instrument_changes: Option<Vec<super::instrument::InstrumentChange>>,
    /// Overrides for generated shared-staff labels owned by this part
    /// (Viritura extension `_x.viritura.condensingLabels[]`).
    #[serde(skip_serializing_if = "Option::is_none", rename = "condensingLabels")]
    pub condensing_labels: Option<Vec<CondensingLabelOverride>>,
}

/// Which generated shared-staff label a [`CondensingLabelOverride`] targets.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum CondensingLabelSlot {
    /// The label where the staff's condensing state changes ("a 2", "1.", an instrument name).
    Entry,
    /// The mid-measure "a N" label where players join.
    Unison,
}

impl CondensingLabelSlot {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Entry => "entry",
            Self::Unison => "unison",
        }
    }
}

/// Display override for one generated shared-staff label
/// (`_x.viritura.condensingLabels[]` on a part measure).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct CondensingLabelOverride {
    pub slot: CondensingLabelSlot,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hidden: Option<bool>,
}

impl PartMeasure {
    pub(crate) const STEMMED_SOLO: &'static str = "stemmedSolo";

    pub(crate) fn uses_stemmed_solo(&self) -> bool {
        self.condensing_override.as_deref() == Some(Self::STEMMED_SOLO)
    }

    /// The override for `slot`, when this measure stores one.
    pub fn condensing_label(&self, slot: CondensingLabelSlot) -> Option<&CondensingLabelOverride> {
        self.condensing_labels
            .as_deref()?
            .iter()
            .find(|label| label.slot == slot)
    }
}

/// One staff-targeted grouping-display override
/// (`_x.viritura.groupingDisplayOverrides[]` on a part measure).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StaffGroupingDisplayOverride {
    /// 1-based staff number within this part.
    pub staff: u32,
    /// Forced grouping-display mode for this staff's meter.
    pub grouping_display: GroupingDisplay,
}

/// MNX `staff-config`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StaffConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<u32>,
}

/// MNX `positioned-staff-config`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PositionedStaffConfig {
    pub config: StaffConfig,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<RhythmicPosition>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staff: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct IdPair {
    pub start: String,
    pub end: String,
}

/// Counter printed with a measure-repeat sign so players can track the current
/// iteration (MNX `measure-repeat-counter`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MeasureRepeatCounter {
    pub count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placement: Option<MultiStaffPlacement>,
}

/// A simile marking: "repeat all music in the previous N measures"
/// (MNX `measure-repeat`). Only the first bar of a multi-bar repeat carries it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MeasureRepeat {
    /// Number of measures the sign repeats.
    pub number: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counter: Option<MeasureRepeatCounter>,
    /// Whether to print the count above the sign. `None` and `Auto` leave the
    /// decision to engraving convention.
    #[serde(skip_serializing_if = "Option::is_none", rename = "displayNumber")]
    pub display_number: Option<crate::raw::YesNoAuto>,
    /// Vertical origin of the glyph on the staff; `None` means centred.
    #[serde(skip_serializing_if = "Option::is_none", rename = "staffPosition")]
    pub staff_position: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MnxArpeggio {
    pub position: RhythmicPosition,
    pub span: IdPair,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub direction: Option<ArpeggioDirection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arrow: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NonArpeggio {
    pub position: RhythmicPosition,
    pub span: IdPair,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
}

// -- PartMeasure: model-internal type (no Deserialize).
//
// Construction goes through `promote::measure::promote_part_measure`
// (full parse) or `promote::promote_part_measure_json` (external
// patch flow). See `docs/spec/data-model-pipeline.md`.

/// A glissando whose target is reached by returning across a repeat barline.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct RepeatGlissando {
    pub(crate) source: String,
    pub(crate) glissando: Glissando,
    pub(crate) start_measure: usize,
    pub(crate) end_measure: usize,
    pub(crate) direction: f64,
    pub(crate) pitch_steps: i32,
    pub(crate) target_has_forward_glissando: bool,
}

/// An authored beam whose members run through more than one measure.
///
/// Every measure the beam touches carries the same record, so each measure's
/// layout agrees on membership and stem direction, and the system renderer can
/// draw a continuation fragment when a system break interrupts the group.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub(crate) struct SpanningBeam {
    /// Index of the measure whose `beams` declares the group.
    pub(crate) declaring_measure: usize,
    /// Position of the group within the declaring measure's `beams`.
    pub(crate) beam_index: usize,
    pub(crate) beam: super::beam::Beam,
    /// Stem direction shared by the whole group, or `None` when sequence-level
    /// intent (forced stems, contested voices) already decides each member.
    pub(crate) stem_up: Option<bool>,
    /// Beam count implied by each member's duration, in `beam.events` order.
    pub(crate) member_levels: Vec<u32>,
}

/// Resolved measure — global + part data merged for rendering.
#[derive(Debug, Clone)]
pub struct ResolvedMeasure {
    pub index: usize,
    /// Honor authored beams exclusively rather than supplying automatic groups.
    pub(crate) use_beams: bool,
    pub global: GlobalMeasure,
    pub part: PartMeasure,
    /// Layout-only harmony lane cloned from global events; never part-measure data.
    pub(crate) chord_symbols: Option<Vec<ChordSymbol>>,
    /// This measure is represented by a measure-repeat sign at this index or an
    /// earlier index in the same part. Derived during resolution; never stored.
    pub measure_repeat_covered: bool,
    /// Effective barline at this measure's trailing boundary.
    pub(crate) trailing_barline_kind: super::barline::ResolvedBarlineKind,
    /// Previous measure's ending boundary, retained for prefix spacing.
    pub prev_barline_type: Option<super::barline::BarlineType>,
    pub prev_has_repeat_end: bool,
    pub active_time: TimeSignature,
    pub active_key: KeySignature,
    /// Previous-playthrough key signature restored at a repeat start.
    pub(crate) repeat_key_restatement_from: Option<KeySignature>,
    /// Meter restored at a repeat start after a change within the repeated span.
    pub(crate) repeat_time_restatement: Option<TimeSignature>,
    /// A carried clef is engraved again at a repeat start.
    pub(crate) repeat_clef_restatement: bool,
    /// Signature reminders inherited from a first ending are enclosed in brackets.
    pub(crate) repeat_ending_brackets: bool,
    /// The staff re-enters after a cutaway. Standard engraving practice
    /// engraves its full-size signatures on a staff extension before the
    /// entry barline, without displacing the rhythmic columns.
    pub(crate) cutaway_entry: bool,
    /// The display key in effect in the measure immediately before this one.
    /// Used to draw cancellation naturals when a key change reduces or removes
    /// accidentals (e.g. a change to an open/atonal key must show the previous
    /// signature being cancelled). Equals `active_key` when no change occurs.
    pub prev_key: KeySignature,
    /// Courtesy signatures after the system-end barline. Derived only for the
    /// outgoing measure at a true system break.
    pub(crate) system_end: SystemEndCourtesy,
    /// IDs of notes tied into this measure from an earlier measure. These
    /// continuations suppress automatic accidental spacing unless the renderer
    /// elects to show a courtesy accidental at a system start.
    pub tie_continuation_ids: Vec<String>,
    /// Authored beams crossing this measure's barlines, declared here or in a
    /// neighbouring measure. Derived during resolution; never stored.
    pub(crate) spanning_beams: Vec<SpanningBeam>,
    pub(crate) repeat_glissandos: Vec<RepeatGlissando>,
    /// Staff line count in force at the start of this measure.
    /// The canonical five-line coordinate frame remains unchanged.
    pub active_staff_lines: u32,
    /// Transposition interval to apply when rendering (staff_distance, half_steps).
    /// Only set when useWritten is true and the part has a transposition.
    /// Convention (MNX): sounding + interval = written.
    pub transposition: Option<(i32, i32)>,
    pub(crate) source_transpositions: HashMap<usize, Option<(i32, i32)>>,
    /// Per-key diatonic adjustment used when the written key is flipped to its
    /// enharmonic equivalent. This changes note names without changing pitch.
    pub written_diatonic_adjustment: i32,
    /// Whether a condensing mode change occurs at this measure (condensed staves only).
    /// When true, a dashed condensing change marker should be rendered at the barline.
    pub condensing_change: bool,
    /// Kit components for percussion parts (cloned from Part.kit during resolve).
    /// Used by layout to look up staffPosition + notehead shape for kit-notes.
    pub kit: Option<HashMap<String, KitComponent>>,
    /// Whether this visual staff has lyrics anywhere in the document.
    /// Automatic dynamics use the conventional above-staff side on vocal staves.
    pub staff_has_lyrics: bool,
    /// Whether the source part has native tablature anywhere in the document.
    /// Tuning alone does not request a companion staff.
    pub(crate) staff_has_tablature: bool,
    /// Whether a TAB staff replaces this staff's notation (`tablature: "tab"`).
    pub(crate) staff_tablature_only: bool,
    /// The staff-local synchronous meter in effect for this staff at this
    /// measure (`_x.viritura.staffMeters`, inherited until changed/reset),
    /// or `None` when this staff follows the global meter. Only populated by
    /// per-staff resolution (`resolve_measures_for_staff`); whole-part
    /// resolution leaves this `None` since a single `PartMeasure` can carry
    /// several staves with different effective meters.
    pub effective_staff_meter: Option<crate::model::staff_meter::EffectiveStaffMeter>,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct CourtesyKeySignature {
    pub(crate) key: KeySignature,
    pub(crate) clef: Clef,
}

/// Courtesy furniture at a system break: a clef before an ordinary barline or
/// after an end repeat, and key and time signatures after the barline.
/// The slot widths are shared by every staff of the system, including staves
/// that show nothing, so barlines, beat columns, and courtesy meters align.
#[derive(Debug, Clone, Default, Serialize)]
pub(crate) struct SystemEndCourtesy {
    pub(crate) clef: Option<Clef>,
    /// Courtesy clef after an end-repeat announces only the following music.
    pub(crate) clef_after_barline: bool,
    /// Widest courtesy clef plus barline clearance on any staff, in staff
    /// spaces, reserved inside the outgoing measure before its barline.
    pub(crate) clef_slot_sp: f64,
    pub(crate) suffix_clef_slot_sp: f64,
    pub(crate) key: Option<CourtesyKeySignature>,
    pub(crate) time: Option<TimeSignature>,
    /// Widest courtesy key on any staff of the system, in staff spaces.
    pub(crate) key_slot_sp: f64,
    /// Left-hand ink extent of the system-end barline, in staff spaces.
    pub(crate) barline_left_extent_sp: f64,
    /// Right-hand ink extent of the system-end barline, in staff spaces.
    pub(crate) barline_right_extent_sp: f64,
    /// Staff-line extension beyond the barline, in staff spaces.
    pub(crate) suffix_sp: f64,
}

impl ResolvedMeasure {
    /// A written transposition change can change the signature without a
    /// score-wide (sounding) key declaration.
    pub(crate) fn key_signature_changed(&self) -> bool {
        self.global.key.is_some() || self.active_key != self.prev_key
    }

    /// Rendering interval after applying the active key's enharmonic spelling.
    pub(crate) fn display_transposition(&self) -> Option<(i32, i32)> {
        self.transposition.map(|(staff_distance, half_steps)| {
            (
                staff_distance + self.written_diatonic_adjustment,
                half_steps,
            )
        })
    }

    pub(crate) fn display_transposition_for_source(
        &self,
        part: Option<usize>,
    ) -> Option<(i32, i32)> {
        part.and_then(|index| self.source_transpositions.get(&index))
            .copied()
            .unwrap_or_else(|| self.display_transposition())
    }

    /// The meter that should drive beat semantics for this staff at this
    /// measure: an effective staff-local meter when one is in force
    /// (`_x.viritura.staffMeters`), otherwise the global `active_time`.
    /// Automatic beaming and displayed time signatures both key off this —
    /// never `active_time` directly — so a staff-local meter's own beat
    /// structure and glyph are used wherever the global meter would
    /// otherwise apply.
    pub fn effective_beat_meter(&self) -> &TimeSignature {
        self.effective_staff_meter
            .as_ref()
            .map(|effective| &effective.time_signature)
            .unwrap_or(&self.active_time)
    }

    /// The time signature to print for this staff, if any is due at this
    /// measure. Triggers on either of two independent conditions: the
    /// staff's own `_x.viritura.staffMeters` authors a `Set` or `Reset` entry
    /// at this exact measure, or the global measure authors a fresh `time`
    /// while this staff follows global. A staff carrying an inherited local
    /// meter does not reprint merely because the global meter changed.
    pub fn displayed_time_signature(&self) -> Option<&TimeSignature> {
        if let Some(time) = &self.repeat_time_restatement {
            return Some(time);
        }
        let staff_meter_authored_here = self
            .part
            .staff_meters
            .as_ref()
            .is_some_and(|changes| !changes.is_empty());
        if staff_meter_authored_here {
            return Some(
                self.effective_staff_meter
                    .as_ref()
                    .map(|effective| &effective.time_signature)
                    .unwrap_or(&self.active_time),
            );
        }
        if self.effective_staff_meter.is_some() {
            return None;
        }
        self.global.time.as_ref().map(|_| &self.active_time)
    }
}
