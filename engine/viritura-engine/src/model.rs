//! Score data model — Rust types representing MNX music notation.
//!
//! These types can be deserialized directly from MNX JSON via serde.
//! They mirror the W3C MNX specification structure.

pub mod barline;
pub mod beam;
pub mod chord_symbol;
pub mod clef;
pub mod direction;
pub mod duration;
pub mod event;
pub mod harp;
pub mod instrument;
pub mod key;
pub mod kit;
pub mod layout;
pub mod measure;
pub mod note_markings;
pub mod part;
pub mod performer;
pub mod pitch;
pub mod repeat;
pub mod score;
pub mod staff_meter;
pub mod system_text;
pub mod tablature;
pub mod text;
pub mod text_frame;
pub mod time;

pub use barline::*;
pub use beam::*;
pub use chord_symbol::*;
pub use clef::*;
pub use direction::*;
pub use duration::*;
pub use event::*;
pub use harp::*;
pub use instrument::*;
pub use key::*;
pub use kit::*;
pub use layout::*;
pub use measure::*;
pub use note_markings::*;
pub use part::*;
pub use performer::*;
pub use pitch::*;
pub use repeat::*;
pub use score::*;
pub use staff_meter::*;
pub use system_text::*;
pub use tablature::*;
pub use text::*;
pub use text_frame::*;
pub use time::*;
