mod geometry;
mod presence;
mod staff;
mod tuning;

pub(super) use geometry::system_bottom;
pub(super) use presence::{part_has_tablature, part_shows_tablature};
pub(super) use staff::{render_companion, staff_below_extents};
pub(super) use tuning::{carry_string_configs, config_before_measure, has_string_configs};
