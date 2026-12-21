use super::{grace_order, StaffSourceSpan};
use crate::layout::condensing::MergeMode;
use crate::layout::full_score::FlatStaff;
use crate::layout::mnx_layout::source_engraving::EntryMode;
use crate::model::{
    Duration, PartMeasure, Score, Sequence, SequenceContent, Space, TupletDuration,
};
use num_bigint::BigInt;
use num_rational::BigRational;

fn fraction((n, d): (u64, u64)) -> BigRational {
    BigRational::new(n.into(), d.into())
}

fn whole_notes(duration: &Duration) -> BigRational {
    let base = BigRational::from_float(duration.base.beats() / 4.0)
        .expect("note values are finite binary fractions");
    let scale = BigInt::from(1u8) << duration.dots.unwrap_or(0).min(4096);
    base * BigRational::new(&scale * 2u8 - 1u8, scale)
}

fn quantity(duration: &TupletDuration) -> BigRational {
    whole_notes(&duration.duration) * BigInt::from(duration.multiple)
}

impl StaffSourceSpan {
    fn includes(&self, beat: &BigRational, grace: Option<u64>) -> bool {
        let compare = |position: crate::model::StaffChangePosition| {
            beat.cmp(&fraction(position.fraction))
                .then_with(|| grace_order(grace, position.grace_index))
        };
        compare(self.start).is_ge() && self.end.is_none_or(|end| compare(end).is_lt())
    }

    pub(in crate::layout::mnx_layout) fn includes_position(
        &self,
        position: Option<(u32, u32)>,
    ) -> bool {
        let (n, d) = position.unwrap_or((0, 1));
        self.includes(&fraction((n.into(), d.into())), Some(0))
    }
}

fn invisible_duration(
    duration: TupletDuration,
    grace_anchor: Option<Box<crate::model::Event>>,
) -> SequenceContent {
    SequenceContent::Space(Space {
        duration: (0, 1),
        projected_duration: Some(duration),
        grace_anchor,
    })
}

struct Projection<'a> {
    span: &'a StaffSourceSpan,
    measure: usize,
    voice: usize,
    event_index: usize,
    visible: bool,
}

impl Projection<'_> {
    fn content(
        &mut self,
        content: &mut [SequenceContent],
        beat: &mut BigRational,
        scale: &BigRational,
    ) {
        let mut grace_index = 0u64;
        for index in 0..content.len() {
            if matches!(content[index], SequenceContent::Grace(_)) && grace_index == 0 {
                grace_index = content[index..]
                    .iter()
                    .map_while(|item| match item {
                        SequenceContent::Grace(group) => Some(group.content.len() as u64),
                        _ => None,
                    })
                    .sum();
            }
            let item = &mut content[index];
            match item {
                SequenceContent::Event(event) => {
                    event.id.get_or_insert_with(|| {
                        format!(
                            "__auto_m{}_v{}_e{}",
                            self.measure, self.voice, self.event_index
                        )
                    });
                    if self.span.includes(beat, Some(0)) {
                        self.visible = true;
                    } else {
                        let duration = TupletDuration {
                            duration: event.duration.clone(),
                            multiple: 1,
                        };
                        *beat += quantity(&duration) * scale;
                        let anchor = crate::model::Event {
                            duration: event.duration.clone(),
                            id: event.id.clone(),
                            staff: event.staff,
                            notes: None,
                            rest: None,
                            slurs: None,
                            glissandos: None,
                            markings: None,
                            fermata: None,
                            lyrics: None,
                            stem_direction: None,
                        };
                        *item = invisible_duration(duration, Some(Box::new(anchor)));
                        self.event_index += 1;
                        continue;
                    }
                    *beat += whole_notes(&event.duration) * scale;
                    self.event_index += 1;
                }
                SequenceContent::Grace(group) => {
                    let original_indices = group.source_grace_indices.take();
                    let mut retained_indices = Vec::new();
                    let mut event_index = 0;
                    group.content.retain(|_| {
                        let source_index = original_indices
                            .as_ref()
                            .map_or(grace_index, |indices| indices[event_index]);
                        let keep = self.span.includes(beat, Some(source_index));
                        if keep {
                            retained_indices.push(source_index);
                        }
                        event_index += 1;
                        grace_index -= 1;
                        keep
                    });
                    group.source_grace_indices = Some(retained_indices);
                    self.visible |= !group.content.is_empty();
                }
                SequenceContent::Tuplet(tuplet) => {
                    let inner = quantity(&tuplet.inner);
                    let scale = if *inner.numer() == BigInt::from(0u8) {
                        scale.clone()
                    } else {
                        scale * quantity(&tuplet.outer) / inner
                    };
                    self.content(&mut tuplet.content, beat, &scale);
                }
                SequenceContent::MultiNoteTremolo(tremolo) => {
                    *beat += quantity(&tremolo.outer) * scale;
                    self.event_index += tremolo.content.len();
                    if self
                        .span
                        .includes(&(&*beat - quantity(&tremolo.outer) * scale), Some(0))
                    {
                        self.visible = true;
                    } else {
                        *item = invisible_duration(tremolo.outer.clone(), None);
                    }
                }
                SequenceContent::Space(space) => {
                    let (n, d) = space.duration;
                    if d > 0 {
                        *beat += fraction((n.into(), d.into())) * scale;
                    }
                }
                SequenceContent::Other(_) => {}
            }
        }
    }
}

impl StaffSourceSpan {
    pub(in crate::layout::mnx_layout) fn project_sequence(
        &self,
        sequence: &mut Sequence,
        measure: usize,
    ) -> bool {
        if sequence.full_measure.is_some() {
            return self.includes_position(None);
        }
        let mut projection = Projection {
            span: self,
            measure,
            voice: sequence.source_seq_index.unwrap_or(0),
            event_index: 0,
            visible: false,
        };
        projection.content(
            &mut sequence.content,
            &mut fraction((0, 1)),
            &fraction((1, 1)),
        );
        projection.visible
    }
}

fn retain<T>(items: &mut Option<Vec<T>>, mut keep: impl FnMut(&T) -> bool) {
    if let Some(items) = items {
        items.retain(|item| keep(item));
    }
}

fn append<T>(target: &mut Option<Vec<T>>, source: Option<Vec<T>>) {
    if let Some(source) = source.filter(|items| !items.is_empty()) {
        target.get_or_insert_with(Vec::new).extend(source);
    }
}

fn restate_incoming_clef(
    part: &mut PartMeasure,
    span: &StaffSourceSpan,
    score: &Score,
    measure: usize,
    previous: Option<&crate::model::Clef>,
) {
    use crate::model::{Clef, PositionedClef, RhythmicPosition};
    let Some(source) = span.sources.first() else {
        return;
    };
    let start = fraction(span.start.fraction);
    let clef_time = |clef: &PositionedClef| {
        let (n, d) = clef
            .position
            .as_ref()
            .map_or((0, 1), |position| position.fraction);
        fraction((n.into(), d.into()))
    };
    if part
        .clefs
        .iter()
        .flatten()
        .any(|clef| clef_time(clef) == start)
    {
        return;
    }
    let clef = score.parts[source.part_index]
        .measures
        .iter()
        .take(measure + 1)
        .enumerate()
        .rev()
        .find_map(|(index, part)| {
            part.clefs
                .iter()
                .flatten()
                .filter(|clef| {
                    clef.staff.unwrap_or(1) == source.staff_number.unwrap_or(1)
                        && (index < measure || clef_time(clef) <= start)
                })
                .max_by_key(|clef| clef_time(clef))
                .map(|clef| clef.clef.clone())
        })
        .unwrap_or_else(Clef::treble);
    if previous == Some(&clef) {
        return;
    }
    let (Ok(n), Ok(d)) = (u32::try_from(start.numer()), u32::try_from(start.denom())) else {
        return;
    };
    part.clefs.get_or_insert_with(Vec::new).insert(
        0,
        PositionedClef {
            clef,
            position: Some(RhythmicPosition { fraction: (n, d) }),
            staff: source.staff_number,
        },
    );
}

impl StaffSourceSpan {
    pub(in crate::layout::mnx_layout) fn project_directions(&self, part: &mut PartMeasure) {
        let span = self;
        retain(&mut part.clefs, |item| {
            span.includes_position(item.position.as_ref().map(|p| p.fraction))
        });
        retain(&mut part.staff_configs, |item| {
            span.includes_position(item.position.as_ref().map(|p| p.fraction))
        });
        retain(&mut part.expressions, |item| {
            span.includes_position(Some(item.position.fraction))
        });
        retain(&mut part.dynamics, |item| {
            span.includes_position(Some(item.position.fraction))
        });
        retain(&mut part.pedals, |item| {
            span.includes_position(Some(item.position.fraction))
        });
        retain(&mut part.harp_pedals, |item| {
            span.includes_position(Some(item.position.fraction))
        });
        retain(&mut part.ottavas, |item| {
            span.includes_position(Some(item.position.fraction))
        });
    }
}

pub(in crate::layout::mnx_layout) enum MeasureModes {
    Whole(Option<MergeMode>),
    Projected {
        last: Option<EntryMode>,
        changed: bool,
    },
}

pub(in crate::layout::mnx_layout) fn build_measure(
    staff: &FlatStaff,
    measure: usize,
    score: &Score,
    force_divisi: bool,
    previous: Option<&EntryMode>,
) -> (PartMeasure, MeasureModes) {
    use crate::layout::condensing::{first_sounding_position, LabelStyle};
    use crate::layout::mnx_layout::{shared, source_engraving, staff_players};

    let build = || {
        let (part, mode) = shared::build_virtual_part_measure(staff, measure, score, force_divisi);
        (part, MeasureModes::Whole(mode))
    };
    if staff.source_spans.is_empty()
        && (score.performers.is_empty()
            || (!staff.is_condensing() && staff.performer_parts.is_empty()))
    {
        return build();
    }
    let changes = staff_players::player_changes_in(staff, score, measure..measure + 1);
    if staff.source_spans.is_empty() && changes.is_empty() {
        return build();
    }
    let spans = split_at_player_changes(staff, changes);
    let mut result = PartMeasure::default();
    let mut previous = previous.cloned();
    let mut changed = false;
    for (index, span) in spans.iter().enumerate() {
        let mut selected = staff.clone();
        selected.sources.clone_from(&span.sources);
        selected.source_spans.clear();
        let (mut part, mode) =
            shared::build_virtual_measure(&selected, measure, score, force_divisi, Some(span));
        span.project_directions(&mut part);
        let fraction = span.start_fraction().unwrap_or((0, 1));
        let label_mode = mode.as_ref().map(|mode| {
            source_engraving::entry_mode(mode, &selected, score, (measure, fraction), Some(span))
        });
        if label_mode != previous {
            if let Some(mode) = mode.as_ref() {
                changed |= previous.is_some();
                if let Some(label) = source_engraving::entry_label_at(
                    mode,
                    previous.as_ref().map(|previous| &previous.mode),
                    LabelStyle::Orchestral,
                    &selected,
                    score,
                    (measure, fraction),
                    Some(span),
                ) {
                    let position = first_sounding_position(&part, 1.0);
                    if let Some(expression) = label.into_expression(score, measure, position) {
                        part.expressions
                            .get_or_insert_with(Vec::new)
                            .push(expression);
                    }
                }
            }
        }
        if !source_engraving::keeps_entry_label(mode.as_ref(), &selected, score, measure) {
            previous = label_mode;
        }
        span.project_string_configs(&mut part, score, measure, index == 0);
        let mut clef_span = span.clone();
        if let Some(MergeMode::Solo(source)) = mode {
            clef_span.sources = vec![selected.sources[source].clone()];
        } else {
            clef_span
                .sources
                .retain(|source| score.part_is_active_at(source.part_index, measure, fraction));
            clef_span
                .sources
                .sort_by_key(|source| staff_players::ordinal(staff, score, source.part_index));
        }
        restate_incoming_clef(
            &mut part,
            &clef_span,
            score,
            measure,
            result
                .clefs
                .as_ref()
                .and_then(|clefs| clefs.last())
                .map(|clef| &clef.clef),
        );
        append_projection(&mut result, part, index == 0);
    }
    (
        result,
        MeasureModes::Projected {
            last: previous,
            changed,
        },
    )
}

fn split_at_player_changes(
    staff: &FlatStaff,
    changes: Vec<(usize, (u32, u32))>,
) -> Vec<StaffSourceSpan> {
    let mut spans = if staff.source_spans.is_empty() {
        vec![StaffSourceSpan {
            start: super::BAR_START,
            end: None,
            sources: staff.sources.clone(),
        }]
    } else {
        staff.source_spans.clone()
    };
    for (_, (numerator, denominator)) in changes {
        if spans.iter().any(|span| {
            let (n, d) = span.start.fraction;
            u128::from(n) * u128::from(denominator) == u128::from(d) * u128::from(numerator)
        }) {
            continue;
        }
        let position = crate::model::StaffChangePosition {
            fraction: (numerator.into(), denominator.into()),
            grace_index: None,
        };
        if let Some(index) = spans.iter().position(|span| {
            super::compare(span.start, position).is_lt()
                && span
                    .end
                    .is_none_or(|end| super::compare(position, end).is_lt())
        }) {
            let mut next = spans[index].clone();
            next.start = position;
            spans[index].end = Some(position);
            spans.insert(index + 1, next);
        }
    }
    spans
}

fn append_projection(result: &mut PartMeasure, part: PartMeasure, first: bool) {
    if first {
        result.grouping_display_overrides = part.grouping_display_overrides;
        result.measure_repeat = part.measure_repeat;
    }
    result.sequences.extend(part.sequences);
    append(&mut result.clefs, part.clefs);
    append(&mut result.staff_configs, part.staff_configs);
    append(&mut result.string_configs, part.string_configs);
    result
        .projected_string_configs
        .extend(part.projected_string_configs);
    append(&mut result.expressions, part.expressions);
    append(&mut result.dynamics, part.dynamics);
    append(&mut result.pedals, part.pedals);
    append(&mut result.harp_pedals, part.harp_pedals);
    append(&mut result.ottavas, part.ottavas);
    append(&mut result.beams, part.beams);
    append(&mut result.arpeggios, part.arpeggios);
    append(&mut result.non_arpeggios, part.non_arpeggios);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::full_score::FlatSource;
    use crate::model::StaffChangePosition;

    #[test]
    fn staff_change_condensing_ignores_rhythm_outside_the_span() {
        let score = crate::parse::parse_mnx(
            r#"{
              "mnx":{"version":1},"global":{"measures":[{}]},
              "parts":[
                {"id":"a","measures":[{"sequences":[{"content":[
                  {"duration":{"base":"half"},"notes":[{"pitch":{"step":"C","octave":4}}]},
                  {"duration":{"base":"half"},"notes":[{"pitch":{"step":"D","octave":5}}]}
                ]}]}]},
                {"id":"b","measures":[{"sequences":[{"content":[
                  {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"E","octave":4}}]},
                  {"duration":{"base":"quarter"},"notes":[{"pitch":{"step":"F","octave":4}}]},
                  {"duration":{"base":"half"},"notes":[{"pitch":{"step":"G","octave":4}}]}
                ]}]}]}
              ],
              "layouts":[{"id":"L","content":[{"type":"staff","sources":[{"part":"a"},{"part":"b"}]}]}]
            }"#,
        ).unwrap();
        let part_ids = crate::layout::mnx_layout::shared::build_part_id_map(&score);
        let (staves, _) = crate::layout::mnx_layout::shared::flatten_layout(
            &score.layouts[0].content,
            &part_ids,
            &score,
            false,
        );
        let span = StaffSourceSpan {
            start: StaffChangePosition {
                fraction: (1, 2),
                grace_index: None,
            },
            end: None,
            sources: vec![FlatSource::whole_part(0), FlatSource::whole_part(1)],
        };
        let (measure, mode) = crate::layout::mnx_layout::shared::build_virtual_measure(
            &staves[0],
            0,
            &score,
            false,
            Some(&span),
        );
        assert_eq!(mode, Some(crate::layout::condensing::MergeMode::SharedStem));
        assert_eq!(measure.sequences.len(), 1);
        let SequenceContent::Event(chord) = &measure.sequences[0].content[1] else {
            panic!("expected chord at the span start");
        };
        assert_eq!(chord.notes().len(), 2);
    }
}
