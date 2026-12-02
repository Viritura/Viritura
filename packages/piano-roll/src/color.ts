export function cssColorToRgba(text: string): readonly [number, number, number, number] | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("#")) {
    if (trimmed.length === 7) {
      const r = parseInt(trimmed.slice(1, 3), 16);
      const g = parseInt(trimmed.slice(3, 5), 16);
      const b = parseInt(trimmed.slice(5, 7), 16);
      if ([r, g, b].some(Number.isNaN)) return null;
      return [r / 255, g / 255, b / 255, 1];
    }
    if (trimmed.length === 4) {
      const r = parseInt(trimmed[1]! + trimmed[1]!, 16);
      const g = parseInt(trimmed[2]! + trimmed[2]!, 16);
      const b = parseInt(trimmed[3]! + trimmed[3]!, 16);
      if ([r, g, b].some(Number.isNaN)) return null;
      return [r / 255, g / 255, b / 255, 1];
    }
    return null;
  }
  const m = trimmed.match(/^rgba?\(([^)]+)\)$/i);
  if (!m) return null;
  const nums = m[1]!
    .replace("/", ",")
    .split(",")
    .map((p) => Number.parseFloat(p.trim()))
    .filter((n) => Number.isFinite(n));
  if (nums.length < 3) return null;
  const a = nums.length >= 4 ? nums[3]! : 1;
  return [nums[0]! / 255, nums[1]! / 255, nums[2]! / 255, a];
}
