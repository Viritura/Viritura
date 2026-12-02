use crate::layout::config::LayoutConfig;

pub(super) fn default_shoulder_for_chord(chord_len: f64, sp: f64, config: &LayoutConfig) -> f64 {
    let width = chord_len / sp;
    let parameter = width * config.slur_rise_rate / config.slur_height_inf;
    config.slur_height_inf
        * sp
        * (2.0 / std::f64::consts::PI)
        * (std::f64::consts::PI * parameter / 2.0).atan()
}

pub(super) fn default_cp_indent_for_chord(chord_len: f64, sp: f64, config: &LayoutConfig) -> f64 {
    let length_sp = chord_len / sp;
    if length_sp < 2.0 {
        0.20
    } else if length_sp < 10.0 {
        0.25
    } else if length_sp < 18.0 {
        0.20
    } else {
        config.slur_cp_indent.min(0.15)
    }
}
