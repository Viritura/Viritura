function greatestCommonDivisor(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const remainder = x % y;
    x = y;
    y = remainder;
  }
  return x || 1;
}

/**
 * Reduce a fraction to lowest terms with a positive denominator. A zero
 * denominator has no value and reduces to 0/1.
 */
export function reduceFraction(numerator: number, denominator: number): [number, number] {
  if (denominator === 0) return [0, 1];
  const sign = denominator < 0 ? -1 : 1;
  const n = numerator * sign;
  const d = Math.abs(denominator);
  const divisor = greatestCommonDivisor(n, d);
  return [n / divisor, d / divisor];
}

/** Closest whole-note fraction (denominator at most 4096) to a quarter-note beat offset. */
export function beatPositionToFraction(beat: number): [number, number] {
  const wholeNotes = beat / 4;
  let bestNumerator = 0;
  let bestDenominator = 1;
  let bestError = Math.abs(wholeNotes);
  for (let denominator = 1; denominator <= 4096; denominator++) {
    const numerator = Math.round(wholeNotes * denominator);
    const error = Math.abs(wholeNotes - numerator / denominator);
    if (error < bestError) {
      bestNumerator = numerator;
      bestDenominator = denominator;
      bestError = error;
      if (error < 1e-9) break;
    }
  }
  return [bestNumerator, bestDenominator];
}
