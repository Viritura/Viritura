/**
 * Cyclic per-room collaborator slot assignment pairing perceptually distinct
 * colors with Bravura SMuFL glyphs for non-colorblind-reliant identification.
 *
 * Slots are assigned deterministically from the sorted room participant list
 * (host first, then ascending Yjs clientID), so every peer computes the same
 * color and glyph for each participant without extra network coordination and
 * without hash collisions for small-to-medium rooms.
 */

export interface CollaboratorSlot {
  readonly index: number;
  readonly color: string;
  /** SMuFL Bravura codepoint for anonymous avatars and shape differentiation. */
  readonly glyph: string;
  /** Human-readable name for anonymous guests (e.g. "Treble Clef", "Fermata"). */
  readonly glyphName: string;
}

export const COLLABORATOR_SLOTS: readonly CollaboratorSlot[] = [
  { index: 0, color: "#0891b2", glyph: "\uE050", glyphName: "Treble Clef" },
  { index: 1, color: "#e11d48", glyph: "\uE062", glyphName: "Bass Clef" },
  { index: 2, color: "#16a34a", glyph: "\uE4C0", glyphName: "Fermata" },
  { index: 3, color: "#9333ea", glyph: "\uE047", glyphName: "Segno" },
  { index: 4, color: "#ca8a04", glyph: "\uE048", glyphName: "Coda" },
  { index: 5, color: "#0284c7", glyph: "\uECA5", glyphName: "Quarter Note" },
  { index: 6, color: "#ea580c", glyph: "\uE262", glyphName: "Sharp" },
  { index: 7, color: "#be185d", glyph: "\uE261", glyphName: "Natural" },
  { index: 8, color: "#15803d", glyph: "\uE260", glyphName: "Flat" },
  { index: 9, color: "#7c3aed", glyph: "\uE566", glyphName: "Trill" },
];

export function slotForIndex(index: number): CollaboratorSlot {
  const normalized = ((index % COLLABORATOR_SLOTS.length) + COLLABORATOR_SLOTS.length) % COLLABORATOR_SLOTS.length;
  return COLLABORATOR_SLOTS[normalized]!;
}

/**
 * Deterministically assign cyclic slots to all clientIDs currently in a room.
 * The host (when known) always gets slot 0; remaining peers are ordered by
 * ascending clientID so every client agrees on the exact assignment.
 */
export function assignCollaboratorSlots(
  clientIds: readonly number[],
  hostClientId: number | null,
): Map<number, CollaboratorSlot> {
  const unique = Array.from(new Set(clientIds));
  unique.sort((a, b) => {
    if (hostClientId !== null) {
      if (a === hostClientId) return -1;
      if (b === hostClientId) return 1;
    }
    return a - b;
  });

  const assignments = new Map<number, CollaboratorSlot>();
  for (let i = 0; i < unique.length; i += 1) {
    assignments.set(unique[i]!, slotForIndex(i));
  }
  return assignments;
}

/**
 * Returns true when a guest has not chosen a custom display name (empty or
 * the placeholder "Guest"), so the UI can show their assigned Bravura glyph
 * and glyph name instead.
 */
export function isDefaultGuestName(displayName: string): boolean {
  const trimmed = displayName.trim();
  return trimmed.length === 0 || trimmed.toLowerCase() === "guest";
}
