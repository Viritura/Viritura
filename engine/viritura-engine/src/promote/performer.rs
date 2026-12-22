//! Promote root MNX `performers`, resolving part and measure references.

use crate::model::{Global, Part, Performer, PerformerChange};
use crate::promote::vendor_ext::read_viritura_ext;
use crate::promote::PromoteError;
use crate::{raw, raw_viritura};

fn gcd(a: u64, b: u64) -> u64 {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

fn reduce(numerator: i64, denominator: i64) -> Result<(u32, u32), PromoteError> {
    let (Ok(numerator), Ok(denominator)) = (u64::try_from(numerator), u64::try_from(denominator))
    else {
        return Err(PromoteError::InvalidPerformer(
            "instrument change position must not be negative".into(),
        ));
    };
    if denominator == 0 {
        return Err(PromoteError::InvalidPerformer(
            "instrument change position denominator must be positive".into(),
        ));
    }
    let divisor = gcd(numerator, denominator).max(1);
    let narrow = |value: u64| {
        u32::try_from(value / divisor).map_err(|_| {
            PromoteError::InvalidPerformer("instrument change position is too large".into())
        })
    };
    Ok((narrow(numerator)?, narrow(denominator)?))
}

fn part_index(parts: &[Part], id: &str) -> Result<usize, PromoteError> {
    parts
        .iter()
        .position(|part| part.id.as_deref() == Some(id))
        .ok_or_else(|| PromoteError::InvalidPerformer(format!("part '{id}' was not found")))
}

fn promote_change(
    change: raw::InstrumentChange,
    global: &Global,
    parts: &[Part],
    members: &[usize],
) -> Result<PerformerChange, PromoteError> {
    let measure_id: &str = &change.location.measure;
    let measure = global
        .measures
        .iter()
        .position(|measure| measure.id.as_deref() == Some(measure_id))
        .ok_or_else(|| {
            PromoteError::InvalidPerformer(format!("measure '{measure_id}' was not found"))
        })?;
    let [numerator, denominator] = change.location.position.fraction.0;
    let part = part_index(parts, &change.part)?;
    if !members.contains(&part) {
        return Err(PromoteError::InvalidPerformer(format!(
            "instrument change part '{}' is not one of the performer's parts",
            &*change.part
        )));
    }
    Ok(PerformerChange {
        measure,
        fraction: reduce(numerator.0, denominator.0)?,
        part,
    })
}

pub(crate) fn promote_performers(
    performers: Vec<raw::Performer>,
    global: &Global,
    parts: &[Part],
) -> Result<Vec<Performer>, PromoteError> {
    performers
        .into_iter()
        .map(|performer| {
            let members = performer
                .parts
                .iter()
                .map(|id| part_index(parts, id))
                .collect::<Result<Vec<_>, _>>()?;
            let mut changes = performer
                .instrument_changes
                .into_iter()
                .map(|change| promote_change(change, global, parts, &members))
                .collect::<Result<Vec<_>, _>>()?;
            changes.sort_by(|a, b| {
                a.measure.cmp(&b.measure).then_with(|| {
                    (u64::from(a.fraction.0) * u64::from(b.fraction.1))
                        .cmp(&(u64::from(b.fraction.0) * u64::from(a.fraction.1)))
                })
            });
            let ext = read_viritura_ext(performer.x.as_ref()).and_then(|json| {
                serde_json::from_value::<raw_viritura::PerformerExtensions>(
                    serde_json::Value::Object(json.clone()),
                )
                .ok()
            });
            Ok(Performer {
                id: performer.id.map(String::from),
                name: performer.name.map(|name| name.0),
                short_name: performer.short_name.map(|name| name.0),
                parts: members,
                changes,
                show_change_label: ext.as_ref().and_then(|ext| ext.show_change_label),
                show_advance_reminder: ext.as_ref().and_then(|ext| ext.show_advance_reminder),
                change_label_name: ext.as_ref().and_then(|ext| ext.change_label_name),
                change_label_template: ext
                    .as_ref()
                    .and_then(|ext| ext.change_label_template.clone()),
                change_reminder_template: ext.and_then(|ext| ext.change_reminder_template),
            })
        })
        .collect()
}
