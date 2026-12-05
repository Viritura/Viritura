import { DURATION_BEATS, type SequenceContent } from "@viritura/core";
import type { SequenceContent as RawSequenceContent } from "@viritura/core/raw";

type TimedContent = SequenceContent | RawSequenceContent[number];

export interface TimedPart {
  measures: readonly {
    sequences: readonly { content: readonly TimedContent[]; fullMeasure?: unknown }[];
  }[];
}

export interface WholeFraction {
  numerator: bigint;
  denominator: bigint;
}

function fraction(numerator: bigint, denominator: bigint): WholeFraction {
  if (denominator <= 0n) throw new RangeError("duration denominator must be positive");
  let a = numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

function integer(value: number, label: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${label} must be a non-negative safe integer`);
  return BigInt(value);
}

function add(a: WholeFraction, b: WholeFraction): WholeFraction {
  return fraction(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
}

function multiply(a: WholeFraction, b: WholeFraction): WholeFraction {
  return fraction(a.numerator * b.numerator, a.denominator * b.denominator);
}

export function compareWholeFractions(a: WholeFraction, b: WholeFraction): number {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

function noteValue(duration: { base: keyof typeof DURATION_BEATS; dots?: number }): WholeFraction {
  const beats = DURATION_BEATS[duration.base];
  if (beats === undefined) throw new RangeError(`unsupported note value '${duration.base}'`);
  const whole = beats / 4;
  const dots = integer(duration.dots ?? 0, "augmentation dots");
  if (dots > 4096n) throw new RangeError("augmentation dots exceed the supported precision for staff changes");
  const scale = 1n << dots;
  const numerator = whole >= 1 ? BigInt(whole) : 1n;
  const denominator = whole >= 1 ? 1n : BigInt(1 / whole);
  return fraction(numerator * (2n * scale - 1n), denominator * scale);
}

function quantity(value: {
  duration: { base: keyof typeof DURATION_BEATS; dots?: number };
  multiple: number;
}): WholeFraction {
  return multiply(noteValue(value.duration), fraction(integer(value.multiple, "duration multiple"), 1n));
}

function contentDuration(content: readonly TimedContent[]): WholeFraction {
  let total = fraction(0n, 1n);
  for (const item of content) {
    let duration: WholeFraction;
    switch (item.type) {
      case "grace":
        continue;
      case "space":
        duration = fraction(
          integer(item.duration[0], "space numerator"),
          integer(item.duration[1], "space denominator"),
        );
        break;
      case "tuplet": {
        const inner = quantity(item.inner);
        const outer = quantity(item.outer);
        if (inner.numerator === 0n) throw new RangeError("tuplet inner duration must be positive");
        duration = multiply(
          contentDuration(item.content),
          fraction(outer.numerator * inner.denominator, outer.denominator * inner.numerator),
        );
        break;
      }
      case "tremolo":
        duration = quantity(item.outer);
        break;
      case "event":
      case undefined:
        duration = noteValue(item.duration);
        break;
    }
    total = add(total, duration);
  }
  return total;
}

/** Match engraving's longest-written-sequence extent for pickups and open measures. */
export function staffChangeMeasureExtent(
  parts: readonly TimedPart[],
  measureIndex: number,
  meter: { count: number; unit: number },
  isPickup: boolean,
  isOpen: boolean,
): WholeFraction {
  const nominal = fraction(integer(meter.count, "meter count"), integer(meter.unit, "meter unit"));
  if (!isPickup && !isOpen) return nominal;
  let longest = fraction(0n, 1n);
  for (const part of parts) {
    for (const sequence of part.measures[measureIndex]?.sequences ?? []) {
      if (sequence.fullMeasure) continue;
      const duration = contentDuration(sequence.content);
      if (compareWholeFractions(duration, longest) > 0) longest = duration;
    }
  }
  if (isOpen) return compareWholeFractions(longest, nominal) > 0 ? longest : nominal;
  if (longest.numerator === 0n) return nominal;
  return compareWholeFractions(longest, nominal) < 0 ? longest : nominal;
}
