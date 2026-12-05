/**
 * Pagination snapshot helpers for Engrave Mode.
 *
 * MNX represents per-score pagination as `ScoreDefinition.pages[].systems[]`,
 * where each system is a forced break point (start of system) at a measure id,
 * and pages are sequences of authored system anchors. The engine may add
 * automatic system and page breaks between those anchors, so snapshots should
 * contain only user-authored breaks and systems carrying layout overrides.
 *
 * These helpers convert between the MNX-shaped `pages[]` structure and a
 * flatter `Snapshot` form that's easier for UI/mutations to manipulate.
 */
import type { PageDefinition, ScoreDefinition, SystemDefinition } from "./layout";

/** A single system entry in a flat snapshot. */
export interface PaginationEntry extends SystemDefinition {
  /** True when this entry also begins a new page. */
  pageBreak: boolean;
  /** Its original page layout; null means that page inherited from the score. */
  pageLayout?: string | null;
}

/** Flat representation of all authored system/page anchors in one score view. */
export interface PaginationSnapshot {
  /** Ordered system-start entries. The first entry implicitly starts page 0. */
  entries: PaginationEntry[];
}

/** An edit would discard or invalidate authored pagination data. */
export class PaginationEditError extends Error {}

/** Empty snapshot — score uses fully automatic pagination. */
export function emptySnapshot(): PaginationSnapshot {
  return { entries: [] };
}

/**
 * Extract the current pagination snapshot from a `ScoreDefinition`.
 * Returns an empty snapshot if no `pages[]` are authored.
 */
export function extractSnapshot(score: ScoreDefinition): PaginationSnapshot {
  if (!score.pages || score.pages.length === 0) return emptySnapshot();

  const entries: PaginationEntry[] = [];
  for (let pi = 0; pi < score.pages.length; pi++) {
    const page = score.pages[pi]!;
    for (let si = 0; si < page.systems.length; si++) {
      const sys = page.systems[si]!;
      entries.push({
        ...sys,
        pageLayout: page.layout ?? null,
        pageBreak: si === 0 && pi > 0,
      });
    }
  }
  return { entries };
}

/**
 * Build a `pages[]` array from a flat snapshot. Returns `undefined` when
 * the snapshot has no entries (caller should clear `score.pages`).
 *
 * The first entry always starts page 0 regardless of its `pageBreak` flag.
 * Subsequent entries with `pageBreak === true` start new pages; others
 * extend the current page.
 */
export function snapshotToPages(snap: PaginationSnapshot, scoreLayout?: string): PageDefinition[] | undefined {
  if (snap.entries.length === 0) return undefined;

  const groups: PaginationEntry[][] = [[]];
  for (const entry of snap.entries) {
    if (groups[groups.length - 1]!.length > 0 && entry.pageBreak) groups.push([]);
    groups[groups.length - 1]!.push(entry);
  }
  return groups.map((group) => {
    const pageLayout = group.find((entry) => entry.pageLayout !== undefined)?.pageLayout ?? undefined;
    const systems = group.map(({ pageBreak: _pageBreak, pageLayout: originalPageLayout, ...system }) => {
      if (system.layout || originalPageLayout === undefined || (originalPageLayout ?? undefined) === pageLayout) {
        return system;
      }
      const layout = originalPageLayout ?? scoreLayout;
      if (!layout) {
        throw new PaginationEditError("Cannot merge pages with different layouts without a score layout.");
      }
      return { ...system, layout };
    });
    const page: PageDefinition = { systems };
    if (pageLayout) page.layout = pageLayout;
    return page;
  });
}

/** Insert or update a forced break at a measure id. Idempotent. */
export function insertBreak(
  snap: PaginationSnapshot,
  measureId: string,
  kind: "system" | "page",
  layout?: string,
): PaginationSnapshot {
  const entries = snap.entries.slice();
  const idx = entries.findIndex((e) => e.measure === measureId);
  const next: PaginationEntry = {
    ...(idx >= 0 ? entries[idx] : {}),
    measure: measureId,
    pageBreak: kind === "page",
    ...(layout ? { layout } : {}),
  };
  if (idx >= 0) {
    entries[idx] = next;
  } else {
    // Insert in measure-id order if caller provides a comparable string;
    // otherwise append. For numeric m1, m2, … ids this works lexically when
    // padded but not in general. We append and let the caller order via
    // `sortSnapshot` if the document uses non-monotonic ids.
    entries.push(next);
  }
  return { entries };
}

/** Remove a forced break at a measure id. Idempotent. */
export function clearBreak(snap: PaginationSnapshot, measureId: string): PaginationSnapshot {
  const index = snap.entries.findIndex((entry) => entry.measure === measureId);
  if (
    index >= 0 &&
    (snap.entries[index]?.staffChanges?.length || snap.entries[index - 1]?.staffChanges?.some((change) => !change.end))
  ) {
    throw new PaginationEditError(
      "Cannot remove this system while its staff changes depend on that boundary. Edit the staff changes first.",
    );
  }
  return { entries: snap.entries.filter((e) => e.measure !== measureId) };
}

/**
 * Re-order a snapshot's entries to match the provided measure-id order.
 * Entries whose measure is not in `order` are dropped (they no longer
 * exist in the document).
 */
export function sortSnapshot(snap: PaginationSnapshot, order: readonly string[]): PaginationSnapshot {
  const rank = new Map<string, number>();
  order.forEach((id, i) => rank.set(id, i));
  if (snap.entries.some((entry) => !rank.has(entry.measure) && entry.staffChanges?.length)) {
    throw new PaginationEditError(
      "A system with staff changes references a missing measure. Repair its measure reference first.",
    );
  }
  const entries = snap.entries
    .filter((e) => rank.has(e.measure))
    .slice()
    .sort((a, b) => rank.get(a.measure)! - rank.get(b.measure)!);
  return { entries };
}

/**
 * Apply a snapshot to a score definition, returning a new score with
 * `pages` set (or unset, if the snapshot is empty).
 */
export function applySnapshot(score: ScoreDefinition, snap: PaginationSnapshot): ScoreDefinition {
  const pages = snapshotToPages(snap, score.layout);
  const next: ScoreDefinition = { ...score };
  if (pages) next.pages = pages;
  else delete next.pages;
  return next;
}
