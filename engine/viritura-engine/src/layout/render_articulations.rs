// Extracted from render_measure.rs — render_articulations

mod arpeggios;
mod articulations;
mod beam_clearance;
mod fermatas_trills_ornaments;
mod fingerings;
mod stacking;
mod tremolo_breath;

pub(crate) const CAESURA_RIGHT_PAD_SP: f64 = 0.25;

pub(crate) use arpeggios::*;
pub(crate) use articulations::*;
pub(crate) use beam_clearance::clear_articulations_from_beams;
pub(crate) use fermatas_trills_ornaments::*;
pub(crate) use fingerings::*;
pub(crate) use stacking::*;
pub(crate) use tremolo_breath::*;
