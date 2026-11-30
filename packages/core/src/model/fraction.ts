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
