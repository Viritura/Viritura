import { useState } from "react";

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/**
 * Keep the previous Set identity while its contents are unchanged, so a
 * display-list publication that re-derives the same selection does not
 * trigger a redundant repaint.
 */
export function useStableIdSet(next: Set<string>): Set<string> {
  const [stable, setStable] = useState(next);
  if (stable === next || sameIds(stable, next)) return stable;
  setStable(next);
  return next;
}
