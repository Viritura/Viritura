export function cycleSibling<T>(siblings: readonly T[], index: number, direction: 1 | -1): T | undefined {
  if (index < 0 || siblings.length <= 1) return undefined;
  return siblings[(index + direction + siblings.length) % siblings.length];
}
