use super::super::config::LayoutConfig;
use super::super::full_score::{FlatStaff, GroupRange};
use super::super::types::MeasureLayout;
use crate::model::{MultiStaffPlacement, PositionedTextType, Score, SequenceContent};

/// Whether a measure has a top-level event with at least one lyric line.
pub(super) fn measure_has_lyrics(layout: &MeasureLayout) -> bool {
    layout.resolved.part.sequences.iter().any(|sequence| {
        sequence.content.iter().any(|content| {
            matches!(content, SequenceContent::Event(event)
                if event.lyrics.as_ref().is_some_and(|lyrics|
                    lyrics.lines.as_ref().is_some_and(|lines| !lines.is_empty())))
        })
    })
}

/// Minimum distance, in staff spaces, from an upper staff's bottom line to
/// the reserved floor of a dynamics or inter-staff marking lane.
pub(super) const BETWEEN_LANE_FLOOR_SP: f64 = 4.5;

/// Like system-to-system spacing, reserve the dynamic below the low ink it
/// accompanies, rather than taking the maximum of two independent reserves.
pub(super) fn dynamic_floor(
    layout: &MeasureLayout,
    [upper, lower]: [&FlatStaff; 2],
    staff_y: f64,
    lowest_note: f64,
    config: &LayoutConfig,
) -> f64 {
    let sp = config.sp;
    let staff_bottom = staff_y + 4.0 * sp;
    let below_staff = layout
        .resolved
        .part
        .dynamics
        .iter()
        .flatten()
        .any(|dynamic| {
            let shared_lane = dynamic.requests_between_lane()
                && if let Some(part_index) = dynamic.source_part_index {
                    lower
                        .sources
                        .iter()
                        .any(|source| source.part_index == part_index)
                } else {
                    super::staff_sources::shares_lane(upper, lower)
                };
            (dynamic.has_printed_marking() || dynamic.is_gradual())
                && dynamic.staff_end.is_none()
                && !shared_lane
                && !super::super::render_annotations::dynamic_places_above_on_staff(
                    layout, dynamic, staff_y, sp, None, None,
                )
        });
    if !below_staff {
        return staff_bottom;
    }
    let (_, articulation_bottom) =
        super::super::render_geometry::measure_articulation_extent(layout, staff_y, sp, config);
    staff_bottom
        + super::super::below_dynamic_ink_reserve(
            lowest_note.max(articulation_bottom) - staff_bottom,
            sp,
        )
}

pub(super) fn has_between_annotation(
    layouts: &[&MeasureLayout],
    upper: &FlatStaff,
    lower: &FlatStaff,
) -> bool {
    layouts.iter().any(|layout| {
        let has_between_dynamic = layout
            .resolved
            .part
            .dynamics
            .as_ref()
            .is_some_and(|dynamics| {
                dynamics.iter().any(|dynamic| {
                    dynamic.requests_between_lane()
                        && dynamic.source_part_index.is_none_or(|part| {
                            upper.sources.iter().any(|source| source.part_index == part)
                                && lower.sources.iter().any(|source| source.part_index == part)
                        })
                })
            });
        let has_between_harp_pedal =
            layout
                .resolved
                .part
                .harp_pedals
                .as_ref()
                .is_some_and(|settings| {
                    settings.iter().any(|setting| {
                        matches!(
                            setting.placement,
                            None | Some(MultiStaffPlacement::Auto | MultiStaffPlacement::Between)
                        )
                    })
                });
        let has_between_text =
            layout
                .resolved
                .part
                .expressions
                .as_ref()
                .is_some_and(|expressions| {
                    expressions.iter().any(|expression| {
                        expression.placement == Some(MultiStaffPlacement::Between)
                            || (expression.text_type == PositionedTextType::Expression
                                && matches!(
                                    expression.placement,
                                    None | Some(MultiStaffPlacement::Auto)
                                ))
                    })
                });
        has_between_dynamic || has_between_harp_pedal || has_between_text
    })
}

/// Result of content-aware staff-Y placement for a single system.
#[derive(Clone)]
pub(super) struct StaffYPlacement {
    pub(super) offsets: Vec<f64>,
    pub(super) pair_debug: Vec<crate::render::StaffPairDebug>,
    pub(super) number_staff_y: Vec<super::super::render_annotations::BarNumberRowPositions>,
}

/// Compute per-staff vertical offsets for a system.
///
/// `all_staff_layouts` is `[staff][measure]` as references so stitched-horizon
/// chunks can share one globally computed offset vector without cloning.
#[allow(clippy::too_many_arguments)] // placement boundary: geometry and policy are independent inputs
pub(super) fn compute_staff_y_offsets_for_system(
    all_staff_layouts: &[Vec<&MeasureLayout>],
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    sys_y_base: f64,
    justified_gap: f64,
    min_clearance: f64,
    sp: f64,
    staff_height: f64,
    config: &LayoutConfig,
    squish_clamp: bool,
    score: &Score,
) -> StaffYPlacement {
    compute_staff_y_offsets_memoized(
        all_staff_layouts,
        flat_staves,
        group_ranges,
        sys_y_base,
        justified_gap,
        min_clearance,
        sp,
        staff_height,
        config,
        squish_clamp,
        score,
        None,
    )
}

/// [`compute_staff_y_offsets_for_system`] with retained bar-number ink probes.
#[allow(clippy::too_many_arguments)] // placement boundary plus the optional probe memo
#[allow(clippy::too_many_lines)] // one staff-pair placement loop; probes share its provisional offsets
pub(super) fn compute_staff_y_offsets_memoized(
    all_staff_layouts: &[Vec<&MeasureLayout>],
    flat_staves: &[FlatStaff],
    group_ranges: &[GroupRange],
    sys_y_base: f64,
    justified_gap: f64,
    min_clearance: f64,
    sp: f64,
    staff_height: f64,
    config: &LayoutConfig,
    squish_clamp: bool,
    score: &Score,
    mut memo: Option<&mut super::number_ink_memo::NumberInkMemo>,
) -> StaffYPlacement {
    let mut offsets = Vec::with_capacity(flat_staves.len());
    let mut y = sys_y_base;
    offsets.push(y);
    let mut pair_debug = Vec::new();

    for staff_index in 1..flat_staves.len() {
        let staff_bottom = y + staff_height;
        let mut lowest_above = staff_bottom;
        for &layout in &all_staff_layouts[staff_index - 1] {
            let lowest = super::super::render_annotations::lowest_point_in_measure(
                layout,
                y,
                sp,
                config.stem_length,
            );
            lowest_above = lowest_above.max(lowest);
            lowest_above = lowest_above.max(dynamic_floor(
                layout,
                [&flat_staves[staff_index - 1], &flat_staves[staff_index]],
                y,
                lowest,
                config,
            ));
        }
        if let Some(bottom) = super::super::tablature::system_bottom(
            all_staff_layouts[staff_index - 1].iter().copied(),
            y,
            config,
            score,
        ) {
            lowest_above = lowest_above.max(bottom);
        }
        let has_dynamics = all_staff_layouts[staff_index - 1].iter().any(|layout| {
            layout
                .resolved
                .part
                .dynamics
                .as_ref()
                .is_some_and(|dynamics| !dynamics.is_empty())
        });
        let has_between_annotations = super::staff_sources::shares_lane(
            &flat_staves[staff_index - 1],
            &flat_staves[staff_index],
        ) && (has_between_annotation(
            &all_staff_layouts[staff_index - 1],
            &flat_staves[staff_index - 1],
            &flat_staves[staff_index],
        ) || has_between_annotation(
            &all_staff_layouts[staff_index],
            &flat_staves[staff_index - 1],
            &flat_staves[staff_index],
        ));
        let has_lyrics = all_staff_layouts[staff_index - 1]
            .iter()
            .any(|layout| measure_has_lyrics(layout));
        if has_between_annotations || has_dynamics {
            // Standard engraving practice: an inter-staff direction shares one
            // lane with clearance on both adjoining staves, so it needs no more
            // room than an ordinary dynamic and the grand staff stays compact.
            lowest_above = lowest_above.max(staff_bottom + BETWEEN_LANE_FLOOR_SP * sp);
        }
        if has_lyrics {
            lowest_above = lowest_above.max(staff_bottom + 5.0 * sp);
        }
        let provisional: Vec<_> = (0..flat_staves.len())
            .map(|index| {
                offsets.get(index).copied().unwrap_or_else(|| {
                    y + (index + 1 - staff_index) as f64 * (staff_height + justified_gap)
                })
            })
            .collect();
        let number_row = super::number_ink_memo::bounds(
            memo.as_deref_mut(),
            staff_index - 1,
            &provisional,
            || {
                super::system_ink::number_ink_bounds(
                    all_staff_layouts,
                    flat_staves,
                    &provisional,
                    score,
                    config,
                    staff_index - 1,
                    group_ranges,
                )
            },
        );
        if let Some(row) = &number_row {
            lowest_above = lowest_above.max(row.y + row.height);
        }

        let mut above_protrusion = 0.0_f64;
        let receives_meter = crate::layout::time_signatures::spanning::staff_receives_meter(
            staff_index,
            group_ranges,
            flat_staves.len(),
            config.time_signature_settings,
        );
        for &layout in &all_staff_layouts[staff_index] {
            let mut highest = super::super::render_annotations::highest_point_in_measure(
                layout,
                0.0,
                sp,
                config.stem_length,
            );
            if receives_meter {
                if let Some((_left, _right, meter_top)) =
                    crate::layout::time_signatures::above_staff_extent(layout, 0.0, sp, config)
                {
                    highest = highest.min(meter_top);
                }
            }
            if highest < 0.0 {
                above_protrusion = above_protrusion.max(-highest);
            }
            above_protrusion = above_protrusion.max(
                -super::super::render_annotations::global_caesura_top(layout, sp),
            );
            above_protrusion = above_protrusion.max(super::chord_symbols::above_staff_protrusion(
                layout, sp, config,
            ));
        }
        let has_chord_symbols = all_staff_layouts[staff_index].iter().any(|layout| {
            layout
                .resolved
                .chord_symbols
                .as_ref()
                .is_some_and(|chords| !chords.is_empty())
        });
        if has_chord_symbols {
            above_protrusion = above_protrusion.max(super::system_ink::staff_above_protrusion(
                all_staff_layouts,
                flat_staves,
                &provisional,
                score,
                config,
                staff_index,
                group_ranges,
            ));
        }

        if number_row.is_some()
            || (super::super::render_annotations::reserves_number_ink(&config.bar_numbers)
                && super::super::render_annotations::has_multiple_number_locations(
                    &config.bar_numbers,
                ))
        {
            above_protrusion = above_protrusion.max(super::number_ink_memo::protrusion(
                memo.as_deref_mut(),
                staff_index,
                &provisional,
                || {
                    super::system_ink::staff_above_protrusion(
                        all_staff_layouts,
                        flat_staves,
                        &provisional,
                        score,
                        config,
                        staff_index,
                        group_ranges,
                    )
                },
            ));
        }
        let content_y = lowest_above + above_protrusion + min_clearance;
        let standard_y = y + staff_height + justified_gap;
        let upper_staff_bottom_y = staff_bottom;
        y = if squish_clamp {
            standard_y
        } else {
            content_y.max(standard_y)
        };
        offsets.push(y);

        if config.emit_layout_debug {
            pair_debug.push(crate::render::StaffPairDebug {
                upper_staff_index: staff_index - 1,
                justified_gap,
                content_gap: (content_y - upper_staff_bottom_y).max(0.0),
                actual_gap: y - upper_staff_bottom_y,
                min_clearance,
                upper_staff_bottom_y,
                lower_staff_top_y: y,
                upper_lowest_y: lowest_above,
                lower_above_protrusion: above_protrusion,
            });
        }
    }

    let number_staff_y = if config.bar_numbers.on_staff == Some(true)
        && super::super::render_annotations::reserves_number_ink(&config.bar_numbers)
    {
        (0..flat_staves.len())
            .map(|staff| {
                super::number_ink_memo::rows(memo.as_deref_mut(), staff, &offsets, || {
                    super::system_ink::number_row_positions(
                        all_staff_layouts,
                        flat_staves,
                        &offsets,
                        score,
                        config,
                        staff,
                        group_ranges,
                    )
                })
            })
            .collect()
    } else {
        Vec::new()
    };
    StaffYPlacement {
        offsets,
        pair_debug,
        number_staff_y,
    }
}
