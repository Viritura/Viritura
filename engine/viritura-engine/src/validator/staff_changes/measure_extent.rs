use super::Time;
use crate::model::Duration;
use num_bigint::BigInt;
use num_rational::BigRational;
use serde::Deserialize;
use serde_json::Value;

fn rational(numerator: u64, denominator: u64) -> Result<BigRational, String> {
    if denominator == 0 {
        return Err("duration denominator must be positive".into());
    }
    Ok(BigRational::new(numerator.into(), denominator.into()))
}

fn property<'a>(value: &'a Value, key: &str) -> Result<&'a Value, String> {
    value
        .get(key)
        .ok_or_else(|| format!("missing duration field '{key}'"))
}

fn unsigned(value: &Value, label: &str) -> Result<u64, String> {
    value
        .as_u64()
        .ok_or_else(|| format!("{label} must be a non-negative integer"))
}

fn note_value(value: &Value) -> Result<BigRational, String> {
    let duration = Duration::deserialize(value)
        .map_err(|reason| format!("invalid note duration: {reason}"))?;
    let dots = duration.dots.unwrap_or(0);
    if dots > 4096 {
        return Err("augmentation dots exceed the supported precision for staff changes".into());
    }
    let scale = BigInt::from(1u8) << dots;
    let dot_factor = BigRational::new(&scale * 2u8 - 1u8, scale);
    let base = BigRational::from_float(duration.base.beats() / 4.0)
        .ok_or_else(|| "invalid note duration".to_string())?;
    Ok(base * dot_factor)
}

fn quantity(value: &Value) -> Result<BigRational, String> {
    let multiple = unsigned(property(value, "multiple")?, "duration multiple")?;
    Ok(note_value(property(value, "duration")?)? * BigInt::from(multiple))
}

fn content_duration(content: &[Value]) -> Result<BigRational, String> {
    let mut total = BigRational::from_integer(BigInt::from(0u8));
    for item in content {
        let kind = match item.get("type") {
            None => "event",
            Some(value) => value
                .as_str()
                .ok_or_else(|| "sequence content type must be a string".to_string())?,
        };
        let duration = match kind {
            "grace" => continue,
            "space" => {
                let values = property(item, "duration")?
                    .as_array()
                    .filter(|values| values.len() == 2)
                    .ok_or_else(|| "space duration must be a fraction".to_string())?;
                rational(
                    unsigned(&values[0], "space numerator")?,
                    unsigned(&values[1], "space denominator")?,
                )?
            }
            "tuplet" => {
                let inner = quantity(property(item, "inner")?)?;
                if inner.numer() == &BigInt::from(0u8) {
                    return Err("tuplet inner duration must be positive".into());
                }
                let outer = quantity(property(item, "outer")?)?;
                let children = property(item, "content")?
                    .as_array()
                    .ok_or_else(|| "tuplet content must be an array".to_string())?;
                content_duration(children)? * outer / inner
            }
            "tremolo" => quantity(property(item, "outer")?)?,
            "event" => note_value(property(item, "duration")?)?,
            other => return Err(format!("unsupported sequence content type '{other}'")),
        };
        total += duration;
    }
    Ok(total)
}

pub(super) fn measure_extent(
    root: &Value,
    measure_index: usize,
    meter: Time,
    is_pickup: bool,
    is_open: bool,
) -> Result<BigRational, String> {
    if meter.count == 0 {
        return Err("measure meter must be positive".into());
    }
    let nominal = rational(meter.count, meter.unit)?;
    if !is_pickup && !is_open {
        return Ok(nominal);
    }
    let mut longest = BigRational::from_integer(BigInt::from(0u8));
    let parts = root
        .get("parts")
        .and_then(Value::as_array)
        .ok_or_else(|| "parts must be an array".to_string())?;
    for part in parts {
        let sequences = part
            .get("measures")
            .and_then(Value::as_array)
            .and_then(|measures| measures.get(measure_index))
            .and_then(|measure| measure.get("sequences"))
            .and_then(Value::as_array);
        for sequence in sequences.into_iter().flatten() {
            if sequence
                .get("fullMeasure")
                .is_some_and(|value| !value.is_null())
            {
                continue;
            }
            let content = property(sequence, "content")?
                .as_array()
                .ok_or_else(|| "sequence content must be an array".to_string())?;
            longest = longest.max(content_duration(content)?);
        }
    }
    if is_open {
        Ok(longest.max(nominal))
    } else if longest.numer() == &BigInt::from(0u8) {
        Ok(nominal)
    } else {
        Ok(longest.min(nominal))
    }
}
