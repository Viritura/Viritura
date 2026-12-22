//! Change labels and advance reminders generated from performer changes.

use super::reminders::PartSounds;
use crate::model::*;

pub(in crate::layout) fn label_frame() -> StaffTextFramePresentation {
    StaffTextFramePresentation {
        erase_background: Some(true),
        ..Default::default()
    }
}

/// The text of a generated label after its stored overrides. A per-change
/// override in the measure wins: `hidden: true` hides it, `hidden: false`
/// shows it, and nonblank `text` replaces the text. Otherwise a performer
/// template wins over legacy instrument text and the generated default.
fn visible_text(
    score: &Score,
    part: usize,
    measure: usize,
    slot: CondensingLabelSlot,
    shown: bool,
    template: Option<&str>,
    instrument_name: impl Fn() -> String,
) -> Option<String> {
    let stored = score
        .parts
        .get(part)
        .and_then(|part| part.measures.get(measure))
        .and_then(|measure| measure.condensing_label(slot));
    let setting_text = score.parts.get(part).and_then(|part| {
        let ext = &part.instrument_extensions;
        match slot {
            CondensingLabelSlot::Reminder => ext.change_reminder_text.as_ref(),
            _ => ext.change_label_text.as_ref(),
        }
    });
    if !stored
        .and_then(|label| label.hidden)
        .map_or(shown, |hidden| !hidden)
    {
        return None;
    }
    let text = stored
        .and_then(|label| label.text.as_ref())
        .filter(|text| !text.trim().is_empty())
        .cloned()
        .or_else(|| {
            template
                .filter(|template| !template.trim().is_empty())
                .map(|template| template.replace("{instrument}", &instrument_name()))
        });
    let text = if let Some(text) = text {
        text
    } else {
        let name = || match slot {
            CondensingLabelSlot::Reminder => format!("To {}", instrument_name()),
            _ => instrument_name(),
        };
        setting_text
            .filter(|text| !text.trim().is_empty())
            .cloned()
            .unwrap_or_else(name)
    };
    (!text.trim().is_empty()).then_some(text)
}

/// The incoming instrument's name. The tuning is named only when the same
/// instrument changes tuning, as in "Clarinet in A" after "Clarinet in B♭".
fn change_name(
    score: &Score,
    outgoing: Option<usize>,
    incoming: usize,
    abbreviated: bool,
) -> String {
    let next = &score.parts[incoming];
    let include_tuning = outgoing.is_some_and(|outgoing| {
        let previous = &score.parts[outgoing];
        let interval = |part: &Part| {
            part.transposition.as_ref().map_or((0, 0), |t| {
                (t.interval.half_steps, t.interval.staff_distance)
            })
        };
        crate::layout::page::same_instrument(previous, next) && interval(previous) != interval(next)
    });
    crate::layout::page::instrument_change_name(next, include_tuning, abbreviated)
}

struct Styles {
    change_label: bool,
    advance_reminder: bool,
}

fn styles(score: &Score, performer: &Performer) -> Styles {
    let style = super::instrument_change_style(score);
    Styles {
        change_label: performer
            .show_change_label
            .or_else(|| style.and_then(|s| s.show_change_label))
            .unwrap_or(true),
        advance_reminder: performer
            .show_advance_reminder
            .or_else(|| style.and_then(|s| s.show_advance_reminder))
            .unwrap_or(true),
    }
}

/// Append the instrument-change ink owned by `part_index` in `measure_index`:
/// the change label where this part becomes active, and the advance reminder
/// anchored after this part's last sound before the performer leaves it.
pub(in crate::layout) fn append_instructions(
    measure: &mut PartMeasure,
    score: &Score,
    measure_index: usize,
    part_index: usize,
) {
    let Some(performer) = score.switching_performer(part_index) else {
        return;
    };
    let styles = styles(score, performer);
    for (index, change) in performer.changes.iter().enumerate().skip(1) {
        let outgoing = performer.outgoing_part(index);
        if change.part == part_index && change.measure == measure_index {
            if let Some(text) = visible_text(
                score,
                change.part,
                change.measure,
                CondensingLabelSlot::Entry,
                styles.change_label,
                performer.change_label_template.as_deref(),
                || change_name(score, outgoing, change.part, false),
            ) {
                push(
                    measure,
                    text,
                    RhythmicPosition {
                        fraction: change.fraction,
                    },
                    change,
                    CondensingLabelSlot::Entry,
                    1,
                );
            }
        }
        if outgoing != Some(part_index) || change.part == part_index {
            continue;
        }
        let Some((anchor, position, staff)) = PartSounds::new(score, &score.parts[part_index])
            .and_then(|sounds| sounds.anchor(change.measure, change.fraction))
        else {
            continue;
        };
        if anchor != measure_index {
            continue;
        }
        if let Some(text) = visible_text(
            score,
            change.part,
            change.measure,
            CondensingLabelSlot::Reminder,
            styles.advance_reminder,
            performer.change_reminder_template.as_deref(),
            || change_name(score, outgoing, change.part, true),
        ) {
            push(
                measure,
                text,
                position,
                change,
                CondensingLabelSlot::Reminder,
                staff,
            );
        }
    }
}

fn push(
    measure: &mut PartMeasure,
    text: String,
    position: RhythmicPosition,
    change: &PerformerChange,
    slot: CondensingLabelSlot,
    staff: u32,
) {
    let reminder = slot == CondensingLabelSlot::Reminder;
    measure
        .expressions
        .get_or_insert_with(Vec::new)
        .push(TextExpression {
            text: text.into(),
            id: Some(crate::layout::element_id::condensing_label(
                change.part,
                change.measure,
                slot,
            )),
            text_type: PositionedTextType::Expression,
            position,
            placement: Some(MultiStaffPlacement::Above),
            staff: Some(staff),
            voice: None,
            source_part_index: Some(change.part),
            source_expression_index: None,
            instrument_reminder: reminder,
            instrument_change: !reminder,
            manual_offset: None,
            avoid_collisions: None,
            frame: Some(label_frame()),
        });
}
